<template>
  <view class="address-edit-container">
    <form @submit="saveAddress">
      <view class="form-section">
        <view class="form-item">
          <text class="label">收件人</text>
          <input
            class="input"
            name="name"
            placeholder="请输入收件人姓名"
            :value="address.name || ''"
            required
          />
        </view>

        <view class="form-item">
          <text class="label">手机号</text>
          <input
            class="input"
            name="phone"
            type="number"
            placeholder="请输入手机号"
            :value="address.phone || ''"
            maxlength="11"
            required
          />
        </view>
      </view>

      <view class="form-section">
        <view class="form-item">
          <text class="label">所在地区</text>
          <picker mode="region" name="region" :value="regionList" @change="onRegionChange">
            <view class="picker-input">
              <text :class="address.province ? 'selected' : 'placeholder'">
                {{
                  address.province
                    ? address.province + ' ' + address.city + ' ' + address.district
                    : '请选择省市区'
                }}
              </text>
              <icon type="arrowdown" size="16"></icon>
            </view>
          </picker>
        </view>

        <view class="form-item">
          <text class="label">详细地址</text>
          <textarea
            class="textarea"
            name="detailAddress"
            placeholder="请输入街道、楼栋、门牌号等详细信息"
            :value="address.detail || ''"
            auto-height
            maxlength="100"
            required
          />
        </view>
      </view>

      <view class="form-section">
        <view class="form-item switch-item">
          <text class="label">设为默认地址</text>
          <switch name="isDefault" :checked="address.isDefault || false" color="#667eea" />
        </view>
      </view>

      <text class="error-tip" v-if="errorMsg">{{ errorMsg }}</text>

      <button class="save-btn" form-type="submit" :loading="isSaving">保存收货地址</button>
    </form>
  </view>
</template>

<script>
import { request } from '@/shared/api/request'

export default {
  data() {
    return {
      address: {},
      regionList: ['请选择', '请选择', '请选择'],

      isSaving: false,
      errorMsg: '',
      isEdit: false,
    }
  },
  onLoad: function (options) {
    if (options.id) {
      Object.assign(this, {
        isEdit: true,
        address: {
          id: options.id,
        },
      })
      this.loadAddressDetail(options.id)
    }
  },
  methods: {
    loadAddressDetail: function (id) {
      request({
        url: `/addresses/${id}`,
        needAuth: true,
      })
        .then((res) => {
          Object.assign(this, {
            address: res,
          })
          this.updateRegionDisplay(res)
        })
        .catch((err) => {
          console.error('加载地址详情失败:', err)
          uni.showToast({
            title: '加载地址失败',
            icon: 'none',
          })
        })
    },
    updateRegionDisplay: function (address) {
      if (address.province && address.city && address.district) {
        Object.assign(this, {
          regionList: [address.province, address.city, address.district],
        })
      }
    },
    onRegionChange: function (e) {
      const region = e.detail.value
      const address = this.address
      address.province = region[0]
      address.city = region[1]
      address.district = region[2]
      Object.assign(this, {
        address: address,
        regionList: region,
        errorMsg: '',
      })
    },
    validateForm: function (formData) {
      const errors = []
      if (!formData.name || formData.name.trim().length < 2) {
        errors.push('请输入正确的收件人姓名')
      }
      if (!formData.phone || !/^1[3-9]\d{9}$/.test(formData.phone)) {
        errors.push('请输入正确的手机号')
      }
      if (!formData.region || formData.region.length < 3 || formData.region[0] === '请选择') {
        errors.push('请选择所在地区')
      }
      if (!formData.detailAddress || formData.detailAddress.trim().length < 5) {
        errors.push('请输入详细的收货地址')
      }
      return errors
    },
    saveAddress: function (e) {
      if (this.isSaving) return
      const formData = { ...e.detail.value, region: this.regionList }

      const errors = this.validateForm(formData)
      if (errors.length > 0) {
        Object.assign(this, {
          errorMsg: errors[0],
        })
        return
      }
      Object.assign(this, {
        isSaving: true,
        errorMsg: '',
      })
      const addressData = {
        id: this.address.id || null,

        name: formData.name.trim(),
        phone: formData.phone,
        province: formData.region[0],
        city: formData.region[1],
        district: formData.region[2],
        detailAddress: formData.detailAddress.trim(),
        isDefault: formData.isDefault || false,
      }
      const url = this.isEdit ? `/addresses/${addressData.id}` : '/addresses'
      const method = this.isEdit ? 'PUT' : 'POST'
      request({
        url: url,
        method: method,
        data: addressData,
        needAuth: true,
      })
        .then((res) => {
          uni.showToast({
            title: this.isEdit ? '修改成功' : '添加成功',
            icon: 'success',
          })
          setTimeout(() => {
            uni.navigateBack()
          }, 500)
        })
        .catch((err) => {
          Object.assign(this, {
            isSaving: false,
          })
          console.error('保存地址失败:', err)
          uni.showToast({
            title: this.isEdit ? '修改失败' : '添加失败',
            icon: 'none',
          })
        })
    },
    deleteAddress: function () {
      if (!this.isEdit) {
        return
      }
      uni.showModal({
        title: '确认删除',
        content: '确定要删除这个收货地址吗？',
        success: (res) => {
          if (res.confirm) {
            request({
              url: `/addresses/${this.address.id}`,
              method: 'DELETE',
              needAuth: true,
            })
              .then(() => {
                uni.showToast({
                  title: '删除成功',
                  icon: 'success',
                })
                setTimeout(() => {
                  uni.navigateBack()
                }, 500)
              })
              .catch((err) => {
                console.error('删除地址失败:', err)
                uni.showToast({
                  title: '删除失败',
                  icon: 'none',
                })
              })
          }
        },
      })
    },
  },
}
</script>

<style>
.address-edit-container {
  min-height: 100vh;
  background: #f5f5f5;
  padding: 20rpx;
  box-sizing: border-box;
}

.form-section {
  background: #fff;
  border-radius: 12rpx;
  margin-bottom: 20rpx;
  padding: 0 30rpx;
}

.form-item {
  padding: 30rpx 0;
  border-bottom: 2rpx solid #f0f0f0;
}

.form-item:last-child {
  border-bottom: none;
}

.form-item .label {
  display: block;
  font-size: 28rpx;
  color: #333;
  margin-bottom: 15rpx;
  font-weight: 500;
}

.form-item .input {
  width: 100%;
  height: 80rpx;
  background: #f5f5f5;
  border-radius: 8rpx;
  padding: 0 20rpx;
  box-sizing: border-box;
  font-size: 28rpx;
  border: 2rpx solid transparent;
  transition: all 0.3s;
}

.form-item .input:focus {
  border-color: #667eea;
  background: #fff;
}

.picker-input {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 80rpx;
  background: #f5f5f5;
  border-radius: 8rpx;
  padding: 0 20rpx;
  box-sizing: border-box;
  font-size: 28rpx;
  border: 2rpx solid transparent;
  transition: all 0.3s;
}

.picker-input .placeholder {
  color: #999;
}

.picker-input .selected {
  color: #333;
}

.form-item .textarea {
  width: 100%;
  min-height: 120rpx;
  background: #f5f5f5;
  border-radius: 8rpx;
  padding: 20rpx;
  box-sizing: border-box;
  font-size: 28rpx;
  border: 2rpx solid transparent;
  transition: all 0.3s;
}

.form-item .textarea:focus {
  border-color: #667eea;
  background: #fff;
}

.switch-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.save-btn {
  width: 100%;
  height: 90rpx;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border-radius: 45rpx;
  color: #fff;
  font-size: 32rpx;
  border: none;
  margin-top: 40rpx;
  box-shadow: 0 10rpx 30rpx rgba(102, 126, 234, 0.4);
  transition: all 0.3s;
}

.save-btn:active {
  transform: scale(0.98);
  box-shadow: 0 5rpx 20rpx rgba(102, 126, 234, 0.3);
}

.save-btn[disabled] {
  background: #ccc;
  box-shadow: none;
}

.error-tip {
  display: block;
  text-align: center;
  color: #ff5252;
  font-size: 26rpx;
  margin-top: 20rpx;
}

.delete-btn {
  width: 100%;
  height: 90rpx;
  background: #ff5252;
  border-radius: 45rpx;
  color: #fff;
  font-size: 32rpx;
  border: none;
  margin-top: 20rpx;
  transition: all 0.3s;
}

.delete-btn:active {
  transform: scale(0.98);
}
</style>
